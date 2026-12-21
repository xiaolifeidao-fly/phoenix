package barry

import (
	"context"
	"fmt"
	"net/url"
	"strings"

	barryDTO "suffer/service/barry/dto"
)

type UserDetailService struct {
	client *Client
}

func NewUserDetailService(client *Client) *UserDetailService {
	return &UserDetailService{client: client}
}

func (s *UserDetailService) FindByUsername(ctx context.Context, username string) (*barryDTO.DetailResponseDTO[barryDTO.UserDetailDTO], error) {
	response := &barryDTO.DetailResponseDTO[barryDTO.UserDetailDTO]{}
	requestURL := strings.ReplaceAll(innerServicePath(barryInnerUserDetailFindPath), "{username}", strings.TrimSpace(username))
	err := s.client.GetAbsolute(ctx, requestURL, nil, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

func (s *UserDetailService) List(ctx context.Context, query barryDTO.UserDetailQueryDTO) (*barryDTO.ListResponseDTO[barryDTO.UserDetailDTO], error) {
	response := &barryDTO.ListResponseDTO[barryDTO.UserDetailDTO]{}
	err := s.client.GetAbsolute(ctx, innerServicePath(barryInnerUserDetailListPath), buildUserDetailValues(query), response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

func (s *UserDetailService) ListBasic(ctx context.Context, query barryDTO.UserDetailQueryDTO) (*barryDTO.ListResponseDTO[barryDTO.UserDetailDTO], error) {
	requestPath := configuredInnerServicePath(barryInnerUserDetailBasicListPath)
	if requestPath == "" {
		response, err := s.List(ctx, query)
		if err != nil {
			return nil, err
		}
		clearPaymentMethods(response.Data)
		return response, nil
	}

	response := &barryDTO.ListResponseDTO[barryDTO.UserDetailDTO]{}
	err := s.client.GetAbsolute(ctx, requestPath, buildUserDetailValues(query), response)
	if err != nil {
		return nil, err
	}
	clearPaymentMethods(response.Data)
	return response, nil
}

func (s *UserDetailService) ListPaymentMethods(ctx context.Context, query barryDTO.UserDetailQueryDTO) (*barryDTO.ListResponseDTO[barryDTO.PaymentMethodDTO], error) {
	if strings.TrimSpace(query.Username) == "" {
		return nil, fmt.Errorf("username is required")
	}

	requestPath := configuredInnerServicePath(barryInnerUserPaymentMethodListPath)
	if requestPath != "" {
		response := &barryDTO.ListResponseDTO[barryDTO.PaymentMethodDTO]{}
		err := s.client.GetAbsolute(ctx, requestPath, buildUserDetailValues(query), response)
		if err != nil {
			return nil, err
		}
		return response, nil
	}

	response, err := s.List(ctx, query)
	if err != nil {
		return nil, err
	}

	result := &barryDTO.ListResponseDTO[barryDTO.PaymentMethodDTO]{
		Success: response.Success,
		Code:    response.Code,
		Message: response.Message,
	}
	for _, item := range response.Data {
		if item == nil || strings.TrimSpace(item.Username) != strings.TrimSpace(query.Username) {
			continue
		}
		if query.Channel != "" && strings.TrimSpace(item.Channel) != strings.TrimSpace(query.Channel) {
			continue
		}
		result.Data = item.PaymentMethods
		result.Total = len(result.Data)
		return result, nil
	}
	return result, nil
}

func (s *UserDetailService) Save(ctx context.Context, req *barryDTO.SaveUserDetailDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePath(barryInnerUserDetailSavePath), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

func buildUserDetailValues(query barryDTO.UserDetailQueryDTO) url.Values {
	values := buildValues(
		"requestId", query.RequestID,
		"username", query.Username,
		"pageIndex", query.PageIndex,
		"pageSize", query.PageSize,
	)
	values.Set("channel", strings.TrimSpace(query.Channel))
	return values
}

func clearPaymentMethods(users []*barryDTO.UserDetailDTO) {
	for _, item := range users {
		if item != nil {
			item.PaymentMethods = nil
		}
	}
}

func (s *UserDetailService) Update(ctx context.Context, req *barryDTO.UpdateUserDetailDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePath(barryInnerUserDetailUpdatePath), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

func (s *UserDetailService) ChangePassword(ctx context.Context, req *barryDTO.ChangeUserDetailPasswordDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePath(barryInnerUserDetailPasswordUpdatePath), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

func (s *UserDetailService) ResetPubToken(ctx context.Context, req *barryDTO.ResetUserDetailPubTokenDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePath(barryInnerUserDetailPubTokenResetPath), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

// SavePaymentMethod 管理端为用户新增 / 修改支付方式（ALIPAY / WECHAT / WALLET）。
func (s *UserDetailService) SavePaymentMethod(ctx context.Context, req *barryDTO.SaveUserPaymentMethodDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePath(barryInnerUserPaymentMethodSavePath), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

// Ban 封禁做单用户：barry 置封禁状态，pubToken、密码都换成随机值并清掉 Redis 鉴权缓存，banCount+1；解封走 Unban。
// barry 接口的请求体是裸 Long，这里直接发 userId 数字而不是对象。
func (s *UserDetailService) Ban(ctx context.Context, req *barryDTO.BanUserDetailDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePath(barryInnerUserDetailBanPath), req.UserID, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

// Unban 解封做单用户：只把封禁状态改回可用，沿用封禁时换的密码和秘钥，banCount 不变，同时解除登录锁定。
func (s *UserDetailService) Unban(ctx context.Context, req *barryDTO.UnbanUserDetailDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePathWithDefault(barryInnerUserDetailUnbanPath, "/user/detail/unban"), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

// Unlock 解除做单用户的登录锁定（输错密码太多次被锁），清掉该账号所有 IP 上的锁。
func (s *UserDetailService) Unlock(ctx context.Context, req *barryDTO.UnlockUserDetailDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePathWithDefault(barryInnerUserDetailUnlockPath, "/user/detail/unlock"), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

// ResetTotp 重置做单用户的网页登录谷歌验证码：barry 清掉绑定并踢掉已登录的网页会话，用户下次网页登录可重新绑定。
func (s *UserDetailService) ResetTotp(ctx context.Context, req *barryDTO.ResetUserDetailTotpDTO) (*barryDTO.ActionResponseDTO, error) {
	if req == nil {
		return nil, fmt.Errorf("request is nil")
	}
	response := &barryDTO.ActionResponseDTO{Success: true}
	err := s.client.PostAbsolute(ctx, innerServicePathWithDefault(barryInnerUserDetailTotpResetPath, "/user/detail/totp/reset"), req, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}

// ParentOptions 新增做单用户时可选的上级：该渠道下未封禁的管理员。
func (s *UserDetailService) ParentOptions(ctx context.Context, channel string) (*barryDTO.ListResponseDTO[barryDTO.UserParentOptionDTO], error) {
	response := &barryDTO.ListResponseDTO[barryDTO.UserParentOptionDTO]{}
	values := url.Values{}
	values.Set("channel", strings.TrimSpace(channel))
	err := s.client.GetAbsolute(ctx, innerServicePathWithDefault(barryInnerUserDetailParentsPath, "/user/detail/parents"), values, response)
	if err != nil {
		return nil, err
	}
	return response, nil
}
